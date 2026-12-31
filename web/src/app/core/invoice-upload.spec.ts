import { TestBed } from '@angular/core/testing';
import { MatSnackBar } from '@angular/material/snack-bar';
import { Subject } from 'rxjs';
import { Mock } from 'vitest';
import {
  aFailedInvoice,
  aProcessingInvoice,
  FakeInvoiceStore,
} from '../../testing/fake-invoice-store';
import { InvoiceStore } from './invoice-store';
import { InvoiceUpload } from './invoice-upload';
import { INVOICES_CHANGED } from './invoices-changed';
import { InvoiceSummary, StoreError } from './models';

describe('InvoiceUpload', () => {
  const pdf = new File(['%PDF-'], 'invoice.pdf', { type: 'application/pdf' });
  let store: FakeInvoiceStore;
  let answer: Subject<InvoiceSummary>;
  let changed: Mock<() => void>;
  let uploads: InvoiceUpload;

  beforeEach(() => {
    store = new FakeInvoiceStore();
    answer = new Subject();
    store.upload.mockReturnValue(answer);
    store.addSample.mockReturnValue(answer);
    TestBed.configureTestingModule({ providers: [{ provide: InvoiceStore, useValue: store }] });
    changed = vi.fn<() => void>();
    TestBed.inject(INVOICES_CHANGED).subscribe(() => changed());
    uploads = TestBed.inject(InvoiceUpload);
  });

  afterEach(() => TestBed.inject(MatSnackBar).dismiss());

  const message = (expected: string) =>
    vi.waitFor(() =>
      expect(document.querySelector('mat-snack-bar-container')?.textContent).toContain(expected),
    );

  it('gives the file to the store, says that it is read, and has the list load again', async () => {
    uploads.upload(pdf);
    expect(store.upload).toHaveBeenCalledExactlyOnceWith(pdf);
    expect(changed).not.toHaveBeenCalled();

    answer.next(aProcessingInvoice());
    answer.complete();
    await message('Invoice received. Reading it now…');
    expect(changed).toHaveBeenCalledOnce();
  });

  it('adds a sample invoice in the same way', async () => {
    uploads.addSample();
    expect(store.addSample).toHaveBeenCalledOnce();

    answer.next(aProcessingInvoice());
    answer.complete();
    await message('Invoice received. Reading it now…');
    expect(changed).toHaveBeenCalledOnce();
  });

  it('says so when the invoice could not be read', async () => {
    uploads.upload(pdf);
    answer.next(aFailedInvoice());
    await message('Invoice received, but it could not be read. You find it under Not read yet.');
  });

  it('takes one at a time', () => {
    expect(uploads.busy()).toBe(false);
    uploads.upload(pdf);
    expect(uploads.busy()).toBe(true);
    uploads.upload(pdf);
    uploads.addSample();
    expect(store.upload).toHaveBeenCalledOnce();
    expect(store.addSample).not.toHaveBeenCalled();

    answer.complete();
    expect(uploads.busy()).toBe(false);
    uploads.addSample();
    expect(store.addSample).toHaveBeenCalledOnce();
  });

  it('shows why it did not work, and has the list load again: the file may have arrived', async () => {
    uploads.upload(pdf);
    answer.error(new StoreError('other', 'That did not work. Please try again.'));
    await message('That did not work. Please try again.');
    expect(changed).toHaveBeenCalledOnce();
    expect(uploads.busy()).toBe(false);
  });

  it('leaves it to the sign-in page to say that the session has ended', () => {
    const opened = vi.spyOn(TestBed.inject(MatSnackBar), 'open');
    uploads.upload(pdf);
    answer.error(new StoreError('signedOut', 'You are signed out. Sign in again.'));
    expect(opened).not.toHaveBeenCalled();
  });
});
