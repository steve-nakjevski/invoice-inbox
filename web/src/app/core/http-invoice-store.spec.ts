import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { firstValueFrom, Observable } from 'rxjs';
import { HttpInvoiceStore } from './http-invoice-store';
import { InvoiceFields, Problem, StoreError } from './models';
import { Session } from './session';

const fields: InvoiceFields = {
  supplierName: 'Example Paper Ltd',
  invoiceNumber: 'EP-7',
  invoiceDate: '2026-12-01',
  dueDate: null,
  currency: 'EUR',
  lines: [{ description: 'Paper', quantity: 2, unitPrice: 5, amount: 10 }],
  subtotal: 10,
  tax: 2,
  total: 12,
};

describe('HttpInvoiceStore', () => {
  const expire = vi.fn<Session['expire']>();
  let store: HttpInvoiceStore;
  let server: HttpTestingController;

  beforeEach(() => {
    expire.mockReset();
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        { provide: Session, useValue: { expire } },
        HttpInvoiceStore,
      ],
    });
    store = TestBed.inject(HttpInvoiceStore);
    server = TestBed.inject(HttpTestingController);
  });

  afterEach(() => server.verify());

  /** Runs a call, checks verb, address and body, and hands back what the server's answer became. */
  async function answered(
    call: Observable<unknown>,
    method: string,
    url: string,
    body: unknown = null,
  ): Promise<void> {
    const answer = { id: 'x' };
    const result = firstValueFrom(call);
    const request = server.expectOne({ method, url });
    expect(request.request.body).toEqual(body);
    request.flush(answer);
    expect(await result).toEqual(answer);
  }

  it('list() asks for the invoices of one view', async () => {
    await answered(store.list('open'), 'GET', '/api/invoices?status=open');
    await answered(store.list('approved'), 'GET', '/api/invoices?status=approved');
  });

  it('get() asks for one invoice and keeps the id inside its part of the address', async () => {
    await answered(store.get('x'), 'GET', '/api/invoices/x');
    await answered(store.get('a/b?c'), 'GET', '/api/invoices/a%2Fb%3Fc');
  });

  it('upload() posts the file as form data', async () => {
    const file = new File(['%PDF-1.7'], 'invoice.pdf', { type: 'application/pdf' });
    const result = firstValueFrom(store.upload(file));
    const request = server.expectOne({ method: 'POST', url: '/api/invoices' });
    const body = request.request.body as FormData;
    expect(body).toBeInstanceOf(FormData);
    expect((body.get('file') as File).name).toBe('invoice.pdf');
    request.flush({ id: 'x' });
    expect(await result).toEqual({ id: 'x' });
  });

  it('save() puts the version and the fields, and nothing else', async () => {
    const detail = { ...fields, id: 'x', status: 'needsReview', version: 3 };

    await answered(store.save('x', 7, detail), 'PUT', '/api/invoices/x', { version: 7, ...fields });
  });

  it('approve() posts the version and whether a duplicate is confirmed', async () => {
    const url = '/api/invoices/x/approve';
    await answered(store.approve('x', 7), 'POST', url, { version: 7, confirmDuplicate: false });
    await answered(store.approve('x', 7, true), 'POST', url, {
      version: 7,
      confirmDuplicate: true,
    });
  });

  it('reject() posts the version', async () => {
    await answered(store.reject('x', 7), 'POST', '/api/invoices/x/reject', { version: 7 });
  });

  it('retry() posts to the retry address', async () => {
    await answered(store.retry('x'), 'POST', '/api/invoices/x/retry');
  });

  it('enterByHand() posts to the enter-by-hand address', async () => {
    await answered(store.enterByHand('x'), 'POST', '/api/invoices/x/enter-by-hand');
  });

  it('fileUrl() is the address of the PDF', () => {
    expect(store.fileUrl('x')).toBe('/api/invoices/x/file');
    expect(store.fileUrl('a/b')).toBe('/api/invoices/a%2Fb/file');
  });

  describe('exportCsv()', () => {
    const clicked: { href: string | null; download: boolean; attached: boolean }[] = [];

    beforeEach(() => {
      clicked.length = 0;
      vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
        this: HTMLAnchorElement,
      ) {
        clicked.push({
          href: this.getAttribute('href'),
          download: this.hasAttribute('download'),
          attached: this.isConnected,
        });
      });
    });

    afterEach(() => vi.restoreAllMocks());

    it('downloads through a temporary link once the server knows who is asking', async () => {
      const done = firstValueFrom(store.exportCsv());
      const check = server.expectOne({ method: 'GET', url: '/api/auth/me' });
      expect(clicked).toEqual([]);

      check.flush({ email: 'demo@example.com' });
      await done;
      expect(clicked).toEqual([
        { href: '/api/invoices/export.csv', download: true, attached: true },
      ]);
      expect(document.querySelector('a[download]')).toBeNull();
    });

    it.each([
      [401, 'signedOut', 'You are signed out. Sign in again.'],
      [500, 'other', 'That did not work. Please try again.'],
    ])('downloads nothing when the server answers %i', async (status, kind, message) => {
      const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);

      const failed = firstValueFrom(store.exportCsv()).catch((error: unknown) => error);
      server.expectOne('/api/auth/me').flush(null, { status, statusText: 'Answer' });

      expect(await failed).toMatchObject({ kind, message });
      expect(clicked).toEqual([]);
      expect(expire).toHaveBeenCalledTimes(status === 401 ? 1 : 0);
      expect(navigate.mock.calls).toEqual(status === 401 ? [['/sign-in']] : []);
    });

    it('gives up when the server does not say within 15 seconds who is asking', async () => {
      vi.useFakeTimers();
      try {
        const failed = vi.fn();
        store.exportCsv().subscribe({ error: failed });
        const check = server.expectOne('/api/auth/me');

        await vi.advanceTimersByTimeAsync(14_999);
        expect(failed).not.toHaveBeenCalled();
        await vi.advanceTimersByTimeAsync(1);
        expect(failed).toHaveBeenCalledExactlyOnceWith(
          new StoreError('other', 'That did not work. Please try again.'),
        );
        expect(check.cancelled).toBe(true);
        expect(clicked).toEqual([]);
      } finally {
        vi.useRealTimers();
      }
    });
  });

  it('can upload files, and leaves sample invoices and reset to the demo', () => {
    expect(store.canUploadFiles).toBe(true);
    expect(() => store.addSample()).toThrow(Error);
    expect(() => store.reset()).toThrow(Error);
  });

  describe('errors', () => {
    const upload = () => store.upload(new File(['x'], 'invoice.pdf'));
    const save = () => store.save('x', 7, fields);
    const approve = () => store.approve('x', 7);

    async function failure(
      call: Observable<unknown>,
      status: number,
      body: string | object | null = null,
    ): Promise<StoreError> {
      const result = firstValueFrom(call).then(
        () => undefined,
        (error: unknown) => error,
      );
      const [request] = server.match(() => true);
      if (status === 0) {
        request.error(new ProgressEvent('error'));
      } else {
        request.flush(body, { status, statusText: 'Answer' });
      }
      const error = await result;
      expect(error).toBeInstanceOf(StoreError);
      return error as StoreError;
    }

    it('400 on upload is "notPdf"', async () => {
      const error = await failure(upload(), 400, { title: 'Something else' });
      expect(error.kind).toBe('notPdf');
      expect(error.message).toBe('Only PDF files can be uploaded.');
    });

    it('413 is "tooLarge", also as a page of the web server', async () => {
      const error = await failure(upload(), 413, '<html>Request Entity Too Large</html>');
      expect(error.kind).toBe('tooLarge');
      expect(error.message).toBe('That file is too large.');
    });

    it('409 with problems is "blocked"', async () => {
      const problems: Problem[] = [
        {
          code: 'missingField',
          field: 'total',
          level: 'blocking',
          title: 'Total is missing',
          message: 'Type in the total shown on the PDF.',
          sum: null,
        },
      ];
      const error = await failure(approve(), 409, {
        title: 'Fix the highlighted problems first.',
        problems,
      });
      expect(error.kind).toBe('blocked');
      expect(error.message).toBe('Fix the highlighted problems first.');
      expect(error.problems).toEqual(problems);
    });

    it('409 with code "duplicateNeedsConfirmation" is "needsConfirmation"', async () => {
      const error = await failure(approve(), 409, {
        title: 'An approved invoice already has this number.',
        code: 'duplicateNeedsConfirmation',
      });
      expect(error.kind).toBe('needsConfirmation');
      expect(error.message).toBe('An approved invoice already has this number.');
    });

    it('another 409 is "conflict"', async () => {
      const error = await failure(save(), 409, { title: 'The invoice was changed.' });
      expect(error.kind).toBe('conflict');
      expect(error.message).toBe('The invoice was changed.');

      const unreadable = await failure(save(), 409, '<html></html>');
      expect(unreadable.kind).toBe('conflict');
      expect(unreadable.message).toBe('That did not work. Please try again.');
    });

    it('400 on save is "invalid" with the first message of each field', async () => {
      const error = await failure(save(), 400, {
        errors: {
          'lines[0].description': ['Use at most 500 characters.', 'Second.'],
          total: ['The number is too large.'],
        },
      });
      expect(error.kind).toBe('invalid');
      expect(error.message).toBe('Some values cannot be saved. Correct the marked fields.');
      expect(error.fieldErrors).toEqual({
        'lines[0].description': 'Use at most 500 characters.',
        total: 'The number is too large.',
      });

      expect((await failure(save(), 400, 'Bad Request')).fieldErrors).toBeUndefined();
    });

    it('400 on save keeps only what is a list of texts', async () => {
      const errors = {
        total: ['The number is too large.'],
        tax: [],
        currency: 'Not a list',
        subtotal: null,
        lines: [{ message: 'Not a text' }],
      };
      const error = await failure(save(), 400, { errors });
      expect(error.kind).toBe('invalid');
      expect(error.fieldErrors).toEqual({ total: 'The number is too large.' });

      expect((await failure(save(), 400, { errors: ['No.'] })).fieldErrors).toEqual({});
    });

    it('400 anywhere else is "other"', async () => {
      const error = await failure(approve(), 400, { errors: { version: ['Missing.'] } });
      expect(error.kind).toBe('other');
      expect(error.message).toBe('That did not work. Please try again.');
    });

    it('404 is "other" and says the invoice was not found', async () => {
      const error = await failure(store.get('x'), 404);
      expect(error.kind).toBe('other');
      expect(error.message).toBe('This invoice was not found.');
    });

    it.each([0, 500, 502])('an answer with status %i is "other"', async (status) => {
      const error = await failure(store.list('approved'), status, '<html>Bad Gateway</html>');
      expect(error.kind).toBe('other');
      expect(error.message).toBe('That did not work. Please try again.');
      expect(expire).not.toHaveBeenCalled();
    });

    it('401 is "signedOut", forgets the session and goes to /sign-in', async () => {
      const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);

      const error = await failure(store.list('open'), 401);

      expect(error.kind).toBe('signedOut');
      expect(error.message).toBe('You are signed out. Sign in again.');
      expect(expire).toHaveBeenCalledOnce();
      expect(navigate).toHaveBeenCalledExactlyOnceWith('/sign-in');
    });
  });
});
