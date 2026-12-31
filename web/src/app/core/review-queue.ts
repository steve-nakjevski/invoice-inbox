import { computed, inject, Injectable, signal } from '@angular/core';
import { catchError, defer, map, Observable, of, take } from 'rxjs';
import { InvoiceStore } from './invoice-store';
import { InvoiceDetail, InvoiceList, InvoiceSummary } from './models';

const waits = ({ status }: InvoiceSummary) => status === 'needsReview';

/** The invoices that somebody reviews one after the other. */
@Injectable({ providedIn: 'root' })
export class ReviewQueue {
  private readonly store = inject(InvoiceStore);

  private readonly known = signal<readonly InvoiceSummary[]>([]);
  private readonly count = signal<number | null>(null);
  /** Counts what has changed the list. An answer that was asked for before is out of date. */
  private changes = 0;

  /** Waiting invoices in the order they had when the review began. A decided one stays until the next refresh. */
  readonly items = this.known.asReadonly();
  /** All waiting invoices, also those that the store did not list. Null while nobody knows. */
  readonly waiting = this.count.asReadonly();
  private readonly waitingItems = computed(() => this.known().filter(waits));

  /** The order of the list counts from now on. Null when it does not show the waiting ones. */
  start(list: InvoiceList | null): void {
    this.changes++;
    this.known.set(list?.items.filter(waits) ?? []);
    this.count.set(list?.counts.needsReview ?? null);
  }

  /**
   * New facts in the same order, and what has arrived at the end. The invoice to keep is the one on the screen: it
   * has its place also when it is decided. Never fails: then everything stays as it was.
   */
  refresh(keepId: string | null): Observable<void> {
    return defer(() => {
      const change = ++this.changes;
      return this.store.list('open').pipe(
        take(1),
        map((answer) => {
          if (change === this.changes) {
            this.merge(answer, keepId);
          }
        }),
      );
    }).pipe(catchError(() => of(undefined)));
  }

  /** The invoice does not wait any more. Counts at once, before the store has answered again. */
  decided(invoice: InvoiceDetail): void {
    this.changes++;
    if (this.position(invoice.id) !== null) {
      this.known.update((items) => items.map((item) => (item.id === invoice.id ? invoice : item)));
      this.count.update((count) => count && count - 1);
    }
  }

  /** Counted from 1 among those that wait. Null when it does not wait. */
  position(id: string): number | null {
    return this.waitingItems().findIndex((item) => item.id === id) + 1 || null;
  }

  /** The next one down that waits, after the last one the first, and null when there is no other. */
  nextAfter(id: string): InvoiceSummary | null {
    const items = this.known();
    const index = items.findIndex((item) => item.id === id);
    const others = [...items.slice(index + 1), ...items.slice(0, Math.max(index, 0))];
    return others.find(waits) ?? null;
  }

  private merge({ items, counts }: InvoiceList, keepId: string | null): void {
    const fresh = new Map(items.filter(waits).map((item) => [item.id, item]));
    const listedAll = counts.needsReview <= fresh.size;
    const stays = (item: InvoiceSummary) => item.id === keepId && !(waits(item) && listedAll);
    const before = this.known()
      .map((item) => fresh.get(item.id) ?? (stays(item) ? item : null))
      .filter((item) => item !== null);
    const placed = new Set(before.map(({ id }) => id));
    this.known.set([...before, ...[...fresh.values()].filter(({ id }) => !placed.has(id))]);
    this.count.set(counts.needsReview);
  }
}
