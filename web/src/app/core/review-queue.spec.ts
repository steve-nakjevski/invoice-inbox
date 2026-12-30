import { TestBed } from '@angular/core/testing';
import { firstValueFrom, Subject, throwError } from 'rxjs';
import {
  aFailedInvoice,
  anInvoice,
  aProcessingInvoice,
  FakeInvoiceStore,
} from '../../testing/fake-invoice-store';
import { InvoiceStore } from './invoice-store';
import { InvoiceDetail, InvoiceList, StoreError } from './models';
import { ReviewQueue } from './review-queue';

describe('ReviewQueue', () => {
  let store: FakeInvoiceStore;
  let queue: ReviewQueue;
  const [one, two, three] = ['one', 'two', 'three'].map((id) => anInvoice({ id }));

  beforeEach(() => {
    store = new FakeInvoiceStore([one, two, three]);
    TestBed.configureTestingModule({ providers: [{ provide: InvoiceStore, useValue: store }] });
    queue = TestBed.inject(ReviewQueue);
  });

  const answer = () => firstValueFrom(store.list('open'));
  const refresh = (keepId: string | null = null) => firstValueFrom(queue.refresh(keepId));
  const ids = () => queue.items().map(({ id }) => id);
  const waitingIds = () =>
    queue
      .items()
      .filter(({ status }) => status === 'needsReview')
      .map(({ id }) => id);
  const approved = (invoice: InvoiceDetail): InvoiceDetail => ({ ...invoice, status: 'approved' });

  /** Decided on the review page: the store knows it too. */
  function decide(id: string): void {
    store.invoices = store.invoices.map((found) => (found.id === id ? approved(found) : found));
    queue.decided(store.invoices.find((found) => found.id === id)!);
  }

  it('has only the invoices that wait for review, in the order of the list', async () => {
    store.invoices = [
      two,
      aFailedInvoice({ id: 'failed' }),
      one,
      aProcessingInvoice({ id: 'new' }),
    ];
    queue.start(await answer());
    expect(ids()).toEqual(['two', 'one']);
    expect(queue.waiting()).toBe(2);
    expect(['two', 'one', 'failed'].map((id) => queue.position(id))).toEqual([1, 2, null]);

    queue.start(null);
    expect(ids()).toEqual([]);
    expect(queue.waiting()).toBeNull();
  });

  it('keeps the order after a correction, with the new facts', async () => {
    queue.start(await answer());
    const corrected = anInvoice({ id: 'one', supplierName: 'Corrected Ltd' });
    store.invoices = [two, three, corrected];
    await refresh('one');
    expect(ids()).toEqual(['one', 'two', 'three']);
    expect(queue.items()[0].supplierName).toBe('Corrected Ltd');
    expect(queue.position('one')).toBe(1);
  });

  it('adds what arrives at the end', async () => {
    queue.start(await answer());
    store.invoices = [anInvoice({ id: 'new' }), one, two, three];
    await refresh('two');
    expect(ids()).toEqual(['one', 'two', 'three', 'new']);
    expect(queue.waiting()).toBe(4);
  });

  it('fills itself when no list was opened before', async () => {
    await refresh('two');
    expect(ids()).toEqual(['one', 'two', 'three']);
    expect(store.list).toHaveBeenCalledExactlyOnceWith('open');
  });

  it('does not know how many wait before the store has answered', async () => {
    expect(queue.waiting()).toBeNull();
    store.list.mockReturnValueOnce(throwError(() => new StoreError('other', 'No answer.')));
    await refresh('one');
    decide('one');
    expect(queue.waiting()).toBeNull();

    await refresh('one');
    expect(queue.waiting()).toBe(2);
    expect(queue.nextAfter('one')?.id).toBe('two');
  });

  it.each([
    ['one', 'two'],
    ['two', 'three'],
    ['three', 'one'],
    ['unknown', 'one'],
  ])('goes from "%s" to "%s"', async (id, next) => {
    queue.start(await answer());
    expect(queue.nextAfter(id)?.id).toBe(next);
  });

  it('has nothing after the only one', async () => {
    store.invoices = [one];
    queue.start(await answer());
    expect(queue.nextAfter('one')).toBeNull();
  });

  it('goes on from the place of a decided one, before and after the store has answered', async () => {
    queue.start(await answer());
    decide('two');
    for (const later of [() => Promise.resolve(), () => refresh('two')]) {
      await later();
      expect(ids()).toEqual(['one', 'two', 'three']);
      expect(queue.items()[1].status).toBe('approved');
      expect(queue.waiting()).toBe(2);
      expect(queue.position('two')).toBeNull();
      expect(queue.position('three')).toBe(2);
      expect(queue.nextAfter('two')?.id).toBe('three');
    }

    // It goes as soon as another one is open.
    await refresh('three');
    expect(ids()).toEqual(['one', 'three']);
  });

  it('counts a decided one once, and none that did not wait', async () => {
    store.invoices.push(aFailedInvoice({ id: 'failed' }));
    queue.start(await answer());
    decide('two');
    decide('two');
    queue.decided(aFailedInvoice({ id: 'failed', status: 'rejected' }));
    expect(queue.waiting()).toBe(2);
  });

  it('has nothing after the last one that was decided', async () => {
    store.invoices = [one];
    queue.start(await answer());
    decide('one');
    await refresh('one');
    expect(queue.nextAfter('one')).toBeNull();
    expect(queue.waiting()).toBe(0);
  });

  it('drops what was decided somewhere else, also the one that is open', async () => {
    queue.start(await answer());
    store.invoices = [approved(one), approved(two), three];
    await refresh('one');
    expect(ids()).toEqual(['three']);
    expect(queue.nextAfter('one')?.id).toBe('three');
  });

  it('keeps the open one when the store lists only some of many', async () => {
    queue.start(await answer());
    const many = await answer();
    many.items = many.items.filter(({ id }) => id !== 'two');
    many.counts.needsReview = 250;
    const late = new Subject<InvoiceList>();
    store.list.mockReturnValueOnce(late);
    queue.refresh('two').subscribe();
    late.next(many);
    expect(ids()).toEqual(['one', 'two', 'three']);
    expect(queue.waiting()).toBe(250);
  });

  it('changes nothing when the store does not answer, and does not fail', async () => {
    queue.start(await answer());
    decide('one');
    store.list.mockReturnValueOnce(throwError(() => new StoreError('other', 'No answer.')));
    await expect(refresh('one')).resolves.toBeUndefined();
    expect(waitingIds()).toEqual(['two', 'three']);
    expect(queue.waiting()).toBe(2);
  });

  it('does not let an older answer bring a decided one back', async () => {
    queue.start(await answer());
    const before = await answer();
    const late = new Subject<InvoiceList>();
    store.list.mockReturnValueOnce(late);
    queue.refresh('one').subscribe();
    decide('one');
    late.next(before);
    expect(waitingIds()).toEqual(['two', 'three']);
    expect(queue.waiting()).toBe(2);
  });

  it('does not let an older answer replace a newer one', async () => {
    const before = await answer();
    const late = new Subject<InvoiceList>();
    store.list.mockReturnValueOnce(late);
    queue.refresh(null).subscribe();
    store.invoices = [three];
    await refresh();
    late.next(before);
    expect(ids()).toEqual(['three']);
  });
});
