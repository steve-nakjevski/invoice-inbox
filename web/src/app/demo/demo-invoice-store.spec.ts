import { TestBed } from '@angular/core/testing';
import { firstValueFrom, Observable } from 'rxjs';
import { InvoiceDetail, InvoiceFields, InvoiceView, Problem, StoreError } from '../core/models';
import { reading, sample, StoredInvoice } from './demo-data';
import { DemoInvoiceStore } from './demo-invoice-store';

const stateKey = 'invoice-inbox-demo-v2';
const changedMeanwhile = 'The invoice was changed in the meantime.';

describe('DemoInvoiceStore', () => {
  let store: DemoInvoiceStore;

  beforeEach(() => {
    vi.useFakeTimers({ now: new Date('2026-12-30T10:15:42Z') });
    localStorage.clear();
    open();
  });

  afterEach(() => {
    store.ngOnDestroy();
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  function open(): void {
    store = TestBed.runInInjectionContext(() => new DemoInvoiceStore());
  }

  function reload(): void {
    store.ngOnDestroy();
    open();
  }

  function openWith(...invoices: StoredInvoice[]): void {
    localStorage.setItem(stateKey, JSON.stringify(invoices));
    reload();
  }

  /** A sample that is read and waits for review, with the given values in place of its own. */
  function toReview(id: string, createdAt: string, values: Partial<StoredInvoice>): StoredInvoice {
    return sample(id, createdAt, { ...reading(id), status: 'needsReview', ...values });
  }

  const list = (view: InvoiceView) => firstValueFrom(store.list(view));
  const get = (id: string) => firstValueFrom(store.get(id));
  const ids = async (view: InvoiceView) => (await list(view)).items.map((invoice) => invoice.id);
  const counts = async () => (await list('open')).counts;
  const codes = (problems: Problem[]) => problems.map((problem) => problem.code);
  const levels = (problems: Problem[]) => problems.map((problem) => problem.level);
  const blocking = (problems: Problem[]) =>
    problems.filter((problem) => problem.level === 'blocking');

  async function refusal(call: Observable<unknown>): Promise<StoreError> {
    const error = await firstValueFrom(call).then(
      () => null,
      (reason: unknown) => reason,
    );
    expect(error).toBeInstanceOf(StoreError);
    return error as StoreError;
  }

  async function save(id: string, values: Partial<InvoiceFields>): Promise<InvoiceDetail> {
    const invoice = await get(id);
    return firstValueFrom(store.save(id, invoice.version, { ...invoice, ...values }));
  }

  async function approve(id: string, confirmDuplicate?: boolean): Promise<InvoiceDetail> {
    const { version } = await get(id);
    return firstValueFrom(store.approve(id, version, confirmDuplicate));
  }

  /** Adds the copy and waits until it is read. */
  async function addCopy(): Promise<InvoiceDetail> {
    const { id } = await firstValueFrom(store.addSample());
    vi.advanceTimersByTime(2_000);
    return get(id);
  }

  it('starts with the six sample invoices and the right counts', async () => {
    expect(await counts()).toEqual({
      processing: 1,
      needsReview: 3,
      approved: 1,
      rejected: 0,
      failed: 1,
    });
    expect(store.canUploadFiles).toBe(false);
  });

  it('opens with red and amber examples', async () => {
    store.reset();

    const { items, waiting } = await list('open');
    expect(items.map(({ id, status }) => [id, status])).toEqual([
      ['kestrel-finch-220', 'needsReview'],
      ['tallow-street-0098', 'needsReview'],
      ['pinecrest-it-771', 'needsReview'],
      ['odd-instructions-13', 'failed'],
      ['marlowe-freight-5512', 'processing'],
    ]);
    expect(items.map((invoice) => levels(invoice.problems))).toEqual([
      ['blocking', 'note'],
      ['blocking', 'note'],
      ['warning', 'note'],
      [],
      [],
    ]);
    expect(waiting).toEqual({
      withProblems: 3,
      totals: [
        { currency: 'EUR', total: 2157 },
        { currency: 'GBP', total: 334.8 },
        { currency: 'USD', total: 1312.2 },
      ],
      firstId: 'kestrel-finch-220',
    });
    expect(await ids('approved')).toEqual(['bramblewood-1041']);

    vi.advanceTimersByTime(2_000);
    const later = await list('open');
    expect(later.items.map((invoice) => invoice.id)).toEqual([
      'kestrel-finch-220',
      'tallow-street-0098',
      'pinecrest-it-771',
      'marlowe-freight-5512',
      'odd-instructions-13',
    ]);
    expect(levels(later.items[3].problems)).toEqual(['note', 'note']);
    expect(later.waiting.withProblems).toBe(3);
  });

  it('shows what is wrong with the invoices to review', async () => {
    const wrongTotal = await get('kestrel-finch-220');
    expect(blocking(wrongTotal.problems)).toEqual([
      expect.objectContaining({
        field: 'total',
        title: "Total doesn't add up",
        message: 'Subtotal plus tax is 2,057.00, but the total says 2,157.00.',
        sum: { expected: 2057, stated: 2157, difference: 100 },
      }),
    ]);
    const noNumber = await get('tallow-street-0098');
    expect(blocking(noNumber.problems)).toEqual([
      expect.objectContaining({ field: 'invoiceNumber', code: 'missingField' }),
    ]);
    const wrongLine = await get('pinecrest-it-771');
    expect(wrongLine.problems[0]).toMatchObject({
      field: 'lines[1].amount',
      level: 'warning',
      sum: { expected: 450, stated: 495, difference: 45 },
    });
    expect([wrongTotal, noNumber, wrongLine].map((invoice) => invoice.canApprove)).toEqual([
      false,
      false,
      true,
    ]);
  });

  it('gives each open invoice the same problems as its own page', async () => {
    vi.advanceTimersByTime(2_000);
    for (const { id, problems } of (await list('open')).items) {
      expect(problems).toEqual((await get(id)).problems);
    }
  });

  it('lists the open invoices in the same order as the API', async () => {
    const sameTime = '2026-12-14T08:00:00Z';
    openWith(
      sample('bramblewood-1041', '2026-12-01T08:00:00Z', {
        ...reading('bramblewood-1041'),
        status: 'approved',
      }),
      sample('tallow-street-0098', '2026-12-20T08:00:00Z'),
      sample('odd-instructions-13', '2026-12-16T08:00:00Z', { status: 'failed' }),
      // Only notes and no problem at all are the same: here the id decides.
      toReview('marlowe-freight-5512', sameTime, {}),
      toReview('bramblewood-1041-copy', sameTime, { invoiceNumber: 'BW-1042' }),
      toReview('pinecrest-it-771', '2026-12-12T08:00:00Z', {}),
      toReview('kestrel-finch-220', '2026-12-10T08:00:00Z', { total: 2057, currency: null }),
    );

    const { items, waiting } = await list('open');
    expect(items.map((invoice) => [invoice.id, ...levels(invoice.problems)])).toEqual([
      ['kestrel-finch-220', 'blocking', 'note'],
      ['pinecrest-it-771', 'warning', 'note'],
      ['bramblewood-1041-copy'],
      ['marlowe-freight-5512', 'note', 'note'],
      ['odd-instructions-13'],
      ['tallow-street-0098'],
    ]);
    expect(waiting).toMatchObject({ withProblems: 2, firstId: 'kestrel-finch-220' });
  });

  it('adds up the waiting totals per currency', async () => {
    const day = '2026-12-14T08:00:00Z';
    openWith(
      toReview('pinecrest-it-771', day, { currency: 'USD', total: 5 }),
      toReview('kestrel-finch-220', day, { currency: 'EUR', total: 0.1 }),
      toReview('marlowe-freight-5512', day, { currency: 'EUR', total: 0.2 }),
      toReview('tallow-street-0098', day, { currency: null, total: 7 }),
      toReview('odd-instructions-13', day, { currency: 'CHF', total: null }),
      // Not waiting.
      toReview('bramblewood-1041', day, { currency: 'EUR', total: 100, status: 'approved' }),
    );

    const { waiting } = await list('open');
    expect(waiting.totals).toEqual([
      { currency: 'EUR', total: 0.3 },
      { currency: 'USD', total: 5 },
    ]);
    // The same on every tab.
    expect((await list('approved')).waiting).toEqual(waiting);
    expect((await list('rejected')).waiting).toEqual(waiting);
  });

  it('has nothing to sum up when no invoice waits', async () => {
    openWith(sample('odd-instructions-13', '2026-12-16T08:00:00Z', { status: 'failed' }));
    expect((await list('open')).waiting).toEqual({ withProblems: 0, totals: [], firstId: null });
  });

  it('starts anew in a browser that still has the old demo, and tidies that up', async () => {
    const oldKey = 'invoice-inbox-demo-v1';
    localStorage.clear();
    localStorage.setItem(
      oldKey,
      JSON.stringify([sample('odd-instructions-13', '2026-12-16T08:00:00Z', { status: 'failed' })]),
    );
    reload();
    expect(await counts()).toMatchObject({ processing: 1, needsReview: 3, approved: 1 });

    vi.advanceTimersByTime(2_000);
    expect(localStorage.getItem(oldKey)).toBeNull();
  });

  it('gives an invoice without values while it is being read or after that failed', async () => {
    for (const id of ['marlowe-freight-5512', 'odd-instructions-13']) {
      expect(await get(id)).toMatchObject({ supplierName: null, total: null, lines: [] });
    }
    expect(await get('odd-instructions-13')).toMatchObject({
      failureReason: "The AI's answer was cut off before it finished.",
      canRetry: true,
      problems: [],
    });
    expect((await get('marlowe-freight-5512')).canRetry).toBe(false);
  });

  it('keeps changes after a reload (a new store instance reads localStorage)', async () => {
    await save('tallow-street-0098', { invoiceNumber: 'TS-98' });
    await approve('tallow-street-0098');

    reload();

    expect(await get('tallow-street-0098')).toMatchObject({
      status: 'approved',
      invoiceNumber: 'TS-98',
    });
    expect((await counts()).approved).toBe(2);
  });

  it('sees what was done in another tab', async () => {
    const seen = await get('kestrel-finch-220');
    const otherTab = TestBed.runInInjectionContext(() => new DemoInvoiceStore());
    await firstValueFrom(otherTab.reject(seen.id, seen.version));
    otherTab.ngOnDestroy();

    expect(await ids('rejected')).toEqual(['kestrel-finch-220']);
    const { message } = await refusal(store.reject(seen.id, seen.version));
    expect(message).toBe('This invoice can no longer be changed.');
  });

  describe('reset()', () => {
    it('goes back to the six samples', async () => {
      const { version } = await get('kestrel-finch-220');
      await firstValueFrom(store.reject('kestrel-finch-220', version));
      await addCopy();

      store.reset();

      expect(localStorage.getItem(stateKey)).toBeNull();
      expect(await counts()).toEqual({
        processing: 1,
        needsReview: 3,
        approved: 1,
        rejected: 0,
        failed: 1,
      });
      reload();
      expect((await counts()).needsReview).toBe(3);
    });

    it('starts the reading again, and an old timer does not end it early', async () => {
      vi.advanceTimersByTime(1_500);
      store.reset();

      vi.advanceTimersByTime(1_999);
      expect((await get('marlowe-freight-5512')).status).toBe('processing');
      vi.advanceTimersByTime(1);
      expect((await get('marlowe-freight-5512')).status).toBe('needsReview');
    });
  });

  it('starts a reading again after a reload', async () => {
    vi.advanceTimersByTime(1_500);
    reload();

    vi.advanceTimersByTime(1_999);
    expect((await get('marlowe-freight-5512')).status).toBe('processing');
    vi.advanceTimersByTime(1);
    expect((await get('marlowe-freight-5512')).status).toBe('needsReview');
  });

  it('has no timer left once the reading has ended', () => {
    vi.advanceTimersByTime(2_000);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('accepts the invoice whose line prices include tax, with the tax note and no blocking problem', async () => {
    vi.advanceTimersByTime(2_000);

    const invoice = await get('marlowe-freight-5512');
    expect(invoice).toMatchObject({ status: 'needsReview', total: 1116, canApprove: true });
    expect(codes(invoice.problems)).toEqual(['taxIncluded', 'unknownSupplier']);
    expect((await approve(invoice.id)).status).toBe('approved');
  });

  it('addSample() adds a processing invoice that becomes needsReview after 2 seconds', async () => {
    const added = await firstValueFrom(store.addSample());
    expect(added).toMatchObject({
      status: 'processing',
      originalFileName: 'bramblewood-1041-copy.pdf',
      supplierName: null,
      createdAt: '2026-12-30T10:15:42.000Z',
    });

    vi.advanceTimersByTime(1_999);
    expect((await get(added.id)).status).toBe('processing');
    vi.advanceTimersByTime(1);
    expect(await get(added.id)).toMatchObject({
      status: 'needsReview',
      invoiceNumber: 'BW-1041',
      total: 435.84,
    });
  });

  it('addSample() with no sample left throws a conflict "All sample invoices are already added."', async () => {
    await addCopy();
    expect(await refusal(store.addSample())).toMatchObject({
      kind: 'conflict',
      message: 'All sample invoices are already added.',
    });
  });

  describe('save()', () => {
    it('recomputes the problems with checkInvoice', async () => {
      const saved = await save('kestrel-finch-220', { total: 2057 });
      expect(codes(saved.problems)).toEqual(['unknownSupplier']);
      expect(saved.canApprove).toBe(true);
      expect(await get('kestrel-finch-220')).toEqual(saved);
    });

    it('cleans and rounds the values as the API does', async () => {
      const saved = await save('kestrel-finch-220', {
        supplierName: ' Kestrel \t &\u200b Finch\u00a0 ',
        invoiceNumber: ' \u200b ',
        currency: 'gbp',
        lines: [{ description: ' ', quantity: 1.00005, unitPrice: -2.00005, amount: 1.005 }],
        subtotal: -1.005,
        tax: null,
      });
      expect(saved).toMatchObject({
        supplierName: 'Kestrel & Finch',
        invoiceNumber: null,
        currency: 'GBP',
        lines: [{ description: null, quantity: 1.0001, unitPrice: -2.0001, amount: 1.01 }],
        subtotal: -1.01,
        tax: null,
      });
    });

    it('refuses values that are too long, too large or not a currency, and changes nothing', async () => {
      const before = await get('kestrel-finch-220');
      const line = before.lines[0];
      const error = await refusal(
        store.save(before.id, before.version, {
          ...before,
          supplierName: 'x'.repeat(201),
          invoiceNumber: 'x'.repeat(101),
          currency: 'EURO',
          lines: [
            line,
            { ...line, description: 'x'.repeat(501), quantity: 1_000_000, unitPrice: -1e9 },
          ],
          total: 1_000_000_000,
        }),
      );

      expect(error.kind).toBe('invalid');
      expect(error.message).toBe('Some values cannot be saved. Correct the marked fields.');
      expect(error.fieldErrors).toEqual({
        supplierName: 'Use at most 200 characters.',
        invoiceNumber: 'Use at most 100 characters.',
        currency: 'Use a three-letter currency code.',
        'lines[1].description': 'Use at most 500 characters.',
        'lines[1].quantity': 'The number is too large.',
        'lines[1].unitPrice': 'The number is too large.',
        total: 'The number is too large.',
      });
      expect(await get(before.id)).toEqual(before);
    });

    it('refuses too many lines and dates out of range', async () => {
      const before = await get('kestrel-finch-220');
      const lines = Array.from({ length: 201 }, () => before.lines[0]);
      const tooMany = await refusal(store.save(before.id, before.version, { ...before, lines }));
      expect(tooMany.fieldErrors).toEqual({ lines: 'An invoice can have at most 200 lines.' });

      const dates = { invoiceDate: '1999-12-31', dueDate: '2101-01-01' };
      const outOfRange = await refusal(
        store.save(before.id, before.version, { ...before, ...dates }),
      );
      const message = 'The date must be between 2000-01-01 and 2100-12-31.';
      expect(outOfRange.fieldErrors).toEqual({ invoiceDate: message, dueDate: message });
    });
  });

  describe('approve()', () => {
    it('with a blocking problem throws blocked and changes nothing', async () => {
      const before = await get('kestrel-finch-220');
      const error = await refusal(store.approve(before.id, before.version));
      expect(error).toMatchObject({
        kind: 'blocked',
        message: 'Fix the highlighted problems first.',
        problems: before.problems,
      });
      expect(await get(before.id)).toEqual(before);
    });

    it('makes the supplier known for the next invoice', async () => {
      vi.advanceTimersByTime(2_000);
      const next = await save('tallow-street-0098', {
        supplierName: 'MARLOWE  freight ltd',
        invoiceNumber: 'MF-5513',
      });
      expect(codes(next.problems)).toEqual(['unknownSupplier']);

      await approve('marlowe-freight-5512');

      expect((await get(next.id)).problems).toEqual([]);
    });

    it('of the copy throws needsConfirmation and changes nothing; with confirmDuplicate it is approved', async () => {
      const copy = await addCopy();
      const error = await refusal(store.approve(copy.id, copy.version));
      expect(error).toMatchObject({
        kind: 'needsConfirmation',
        message: 'An approved invoice from this supplier already has this number.',
      });
      expect(await get(copy.id)).toEqual(copy);

      expect(await approve(copy.id, true)).toMatchObject({
        status: 'approved',
        problems: [],
        canApprove: false,
        needsDuplicateConfirmation: false,
      });
    });
  });

  it('the added sample is a possible duplicate', async () => {
    const copy = await addCopy();
    expect(copy.problems).toEqual([
      {
        code: 'duplicateInvoice',
        field: 'invoiceNumber',
        level: 'warning',
        title: 'Possible duplicate',
        message: 'An approved invoice from this supplier already has this number.',
        sum: null,
      },
    ]);
    expect(copy).toMatchObject({ canApprove: true, needsDuplicateConfirmation: true });
    // After the blocking ones, although it is the newest.
    expect((await ids('open')).slice(0, 4)).toEqual([
      'kestrel-finch-220',
      'tallow-street-0098',
      copy.id,
      'pinecrest-it-771',
    ]);
  });

  it('does not count a rejected invoice as a duplicate', async () => {
    const asKestrel = {
      supplierName: 'Kestrel & Finch Design Studio',
      invoiceNumber: 'kf-220',
    };
    const saved = await save('tallow-street-0098', asKestrel);
    expect(codes(saved.problems)).toEqual(['duplicateInvoice', 'unknownSupplier']);
    expect(saved.needsDuplicateConfirmation).toBe(false);

    const { version } = await get('kestrel-finch-220');
    await firstValueFrom(store.reject('kestrel-finch-220', version));
    expect(codes((await get(saved.id)).problems)).toEqual(['unknownSupplier']);
  });

  describe('a failed invoice', () => {
    const id = 'odd-instructions-13';

    it('is read after retry(), 2 seconds later, with the values on its PDF', async () => {
      expect(await firstValueFrom(store.retry(id))).toMatchObject({
        status: 'processing',
        failureReason: null,
        canRetry: false,
      });
      vi.advanceTimersByTime(1_999);
      expect((await get(id)).status).toBe('processing');
      vi.advanceTimersByTime(1);
      expect(await get(id)).toMatchObject({
        status: 'needsReview',
        total: 219.01,
        canApprove: true,
      });

      const again = await refusal(store.retry(id));
      expect(again.message).toBe('This invoice cannot be sent again yet.');
    });

    it('can be typed in by hand, once', async () => {
      const opened = await firstValueFrom(store.enterByHand(id));
      expect(opened).toMatchObject({
        status: 'needsReview',
        failureReason: null,
        enteredByHand: true,
        supplierName: null,
        canApprove: false,
      });
      const again = await refusal(store.enterByHand(id));
      expect(again.message).toBe('Only a failed invoice can be typed in by hand.');
    });

    it('can be rejected, but neither saved nor approved', async () => {
      const failed = await get(id);
      const message = 'This invoice could not be read. Send it again or type it in by hand first.';
      expect((await refusal(store.save(id, failed.version, failed))).message).toBe(message);
      expect((await refusal(store.approve(id, failed.version))).message).toBe(message);
      expect((await refusal(store.reject(id, failed.version + 1))).message).toBe(changedMeanwhile);

      expect(await firstValueFrom(store.reject(id, failed.version))).toMatchObject({
        status: 'rejected',
        failureReason: null,
        canRetry: false,
      });
    });
  });

  it('refuses a change from an outdated copy', async () => {
    const seen = await get('kestrel-finch-220');
    await save(seen.id, { total: 2057 });

    for (const call of [
      store.save(seen.id, seen.version, seen),
      store.approve(seen.id, seen.version),
      store.reject(seen.id, seen.version),
    ]) {
      expect(await refusal(call)).toMatchObject({ kind: 'conflict', message: changedMeanwhile });
    }
    expect((await get(seen.id)).total).toBe(2057);
  });

  it('refuses a change while the invoice is read and after the decision', async () => {
    const reading = await get('marlowe-freight-5512');
    expect((await refusal(store.reject(reading.id, reading.version))).message).toBe(
      'This invoice is still being read.',
    );
    const approved = await get('bramblewood-1041');
    expect(await refusal(store.save(approved.id, approved.version, approved))).toMatchObject({
      kind: 'conflict',
      message: 'This invoice can no longer be changed.',
    });
  });

  it('does not know an invoice that is not there', async () => {
    expect(await refusal(store.get('toString'))).toMatchObject({
      kind: 'other',
      message: 'This invoice was not found.',
    });
  });

  it('does nothing before somebody subscribes', async () => {
    const { version } = await get('kestrel-finch-220');
    store.addSample();
    store.reject('kestrel-finch-220', version);
    store.retry('odd-instructions-13');
    expect(await counts()).toMatchObject({ processing: 1, rejected: 0, failed: 1 });
  });

  it('refuses a file', async () => {
    expect((await refusal(store.upload(new File([], 'invoice.pdf')))).kind).toBe('other');
  });

  it('knows where the PDF of each invoice is', () => {
    expect(store.fileUrl('kestrel-finch-220')).toBe('demo/invoices/kestrel-finch-220.pdf');
  });

  it('ignores damaged localStorage and starts fresh', async () => {
    const damaged = [
      '{"half',
      'null',
      '{}',
      '[null]',
      '[{"id":"kestrel-finch-220"}]',
      '[{"id":"unknown","status":"failed","lines":[],"version":1}]',
    ];
    for (const text of damaged) {
      localStorage.setItem(stateKey, text);
      reload();
      expect(await counts()).toMatchObject({ processing: 1, needsReview: 3, approved: 1 });
    }
  });

  describe('without localStorage', () => {
    const refuse = () => {
      throw new DOMException('No access', 'SecurityError');
    };

    it.each(['blocked', 'full'])('keeps changes in memory when it is %s', async (why) => {
      if (why === 'blocked') {
        vi.stubGlobal('localStorage', { getItem: refuse, setItem: refuse, removeItem: refuse });
      } else {
        vi.spyOn(Storage.prototype, 'setItem').mockImplementation(refuse);
      }
      reload();

      const saved = await save('kestrel-finch-220', { total: 2057 });
      expect((await get(saved.id)).total).toBe(2057);
      vi.advanceTimersByTime(2_000);
      expect((await counts()).needsReview).toBe(4);

      // What a page does with its copy does not reach the store.
      saved.lines[0].amount = 0;
      (await get(saved.id)).lines.pop();
      expect((await get(saved.id)).lines.map((line) => line.amount)).toEqual([1020, 460, 220]);

      store.reset();
      expect(await counts()).toMatchObject({ processing: 1, needsReview: 3 });
      expect((await get(saved.id)).total).toBe(2157);
    });
  });

  it('exportCsv() content has the same header row as the API', async () => {
    let file: Blob | undefined;
    let name = '';
    URL.createObjectURL = vi.fn((blob: Blob) => {
      file = blob;
      return 'blob:csv';
    });
    URL.revokeObjectURL = vi.fn();
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      name = this.download;
    });
    await save('tallow-street-0098', { invoiceNumber: 'TS-98' });
    await approve('tallow-street-0098');

    const exported = store.exportCsv();
    expect(file).toBeUndefined();
    await firstValueFrom(exported);

    expect(name).toBe('approved-invoices.csv');
    const bytes = new Uint8Array(await file!.arrayBuffer());
    expect([...bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    // The first approved one comes first.
    expect(new TextDecoder().decode(bytes)).toBe(
      'Supplier,Invoice number,Invoice date,Due date,Currency,Subtotal,Tax,Total,Approved at\r\n' +
        'Bramblewood Office Supplies Ltd,BW-1041,2026-11-12,2026-12-12,GBP,363.20,72.64,435.84,2026-12-02 08:40\r\n' +
        'Tallow Street Kitchen,TS-98,2026-12-04,2026-12-18,GBP,279.00,55.80,334.80,2026-12-30 10:15\r\n',
    );
  });
});
